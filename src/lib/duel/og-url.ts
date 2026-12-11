import { publicOrigin } from "@/lib/site/url";

/** Absolutní URL karty souboje ke sdílení (opengraph-image) podle veřejné adresy prostředí. */
export function duelOgImageUrl(
  locale: string,
  id: string,
  id2: string,
  env: Record<string, string | undefined> = process.env,
): string {
  return `${publicOrigin(env)}/${locale}/bezec/${id}/souboj/${id2}/opengraph-image`;
}
