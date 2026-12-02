/**
 * Cíle odkazů v uživatelském menu v hlavičce (čistá logika, bez prefixu jazyka).
 * Nespárovaný účet míří rovnou na Můj účet, kde je hned nahoře pole pro hledání běžce.
 */
export const ACCOUNT_MENU_HREFS = {
  account: "/ucet",
  entries: "/prihlasky",
  messages: "/zpravy",
} as const;

export function claimRunnerHref(): string {
  return ACCOUNT_MENU_HREFS.account;
}
