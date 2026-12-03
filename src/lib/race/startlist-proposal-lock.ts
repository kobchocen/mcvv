import { startlistDrawConfirmed, type SiteSettings } from "@/lib/settings/site-core";

/**
 * Zámek „Navrhnout startovku“ (#115) po uložení nalosování.
 *
 * Uložení nalosování čísla zapíše do databáze, ale startovku na webu ještě nezveřejní.
 * Od té chvíle generátor nesmí hromadně přečíslovat běžce (`reason: "drawn"`) – ani před
 * zveřejněním, ani když je startovka nouzově skrytá. Ruční úpravy jednotlivých řádků (číslo,
 * prohození, zámek, spec. starty v přihláškách) zůstávají povolené.
 */
export type StartListProposalLock =
  { locked: false } | { locked: true; reason: "published" | "drawn" };

export function startListProposalLock(
  site: Pick<SiteSettings, "startlistPublished" | "startlistDrawnYear">,
  year: number,
): StartListProposalLock {
  if (site.startlistPublished) return { locked: true, reason: "published" };
  if (startlistDrawConfirmed(site, year)) return { locked: true, reason: "drawn" };
  return { locked: false };
}
