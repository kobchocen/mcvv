/**
 * Testovací náhled (Pavel 29. 11.): během aktivního testu B+ vidí přihlášený pořadatel
 * s přístupem k Den závodu tytéž veřejné a TV stránky (online výsledky, resultboard, speaker,
 * oficiální výsledky, přehled trati) s daty testu (stínový ročník 9026). Zapíná se parametrem
 * `?test=1`; anonym ani nikdo mimo běžící test test data nikdy nedostane. Čistá logika.
 */
import { TEST_SHADOW_YEAR } from "./config-core";

/** Parametr URL náhledu (`?test=1`, jako dřív resultboard). */
export const TEST_PREVIEW_PARAM = "test";
export const TEST_PREVIEW_VALUE = "1";
/** Query náhledu pro `Link` (`{ test: "1" }`). */
export const TEST_PREVIEW_QUERY = { [TEST_PREVIEW_PARAM]: TEST_PREVIEW_VALUE } as const;
/** Živé (online) výsledky testu – přímý odkaz z Den závodu a Testovacího režimu. */
export const TEST_LIVE_RESULTS_HREF = "/vysledky/online?test=1";

/** Chce požadavek náhled? (`?test=1`; pole = první hodnota) */
export function wantsTestPreview(value: string | readonly string[] | null | undefined): boolean {
  const first = Array.isArray(value) ? value[0] : value;
  return first === TEST_PREVIEW_VALUE;
}

/** Smí se náhled ukázat: přihlášený s přístupem k Den závodu a běží (nezlikvidovaný) test. */
export function testPreviewAllowed(input: {
  signedIn: boolean;
  raceDayAccess: boolean;
  testRunId: number | null | undefined;
}): boolean {
  return input.signedIn && input.raceDayAccess && input.testRunId != null;
}

/** Odkaz s parametrem náhledu (zachová query i kotvu). */
export function testPreviewHref(href: string): string {
  const hashAt = href.indexOf("#");
  const hash = hashAt === -1 ? "" : href.slice(hashAt);
  const base = hashAt === -1 ? href : href.slice(0, hashAt);
  const [path, query = ""] = base.split("?", 2);
  const params = new URLSearchParams(query);
  params.set(TEST_PREVIEW_PARAM, TEST_PREVIEW_VALUE);
  return `${path}?${params.toString()}${hash}`;
}

/** Titulek stránky v náhledu (záložka prohlížeče) – jediný textový znak testu. */
export function testPreviewTitle(title: string): string {
  return `TEST ${TEST_SHADOW_YEAR} · ${title}`;
}

/** Stránky náhledu pro odkazy ze stránky Testovací režim. */
export const TEST_PREVIEW_PAGES = [
  { key: "online", href: "/vysledky/online" },
  { key: "resultboard", href: "/resultboard/1" },
  { key: "speaker", href: "/mezicasy/speaker" },
  { key: "official", href: `/results/${TEST_SHADOW_YEAR}` },
  { key: "course", href: "/admin/den-zavodu/trat" },
] as const;
