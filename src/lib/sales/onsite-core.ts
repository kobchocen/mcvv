/**
 * Dohláška na místě v pokladně (#222) – čisté funkce bez DB (testovatelné, bezpečné i pro
 * klientský bundle).
 *
 * Obsluha zadá údaje běžce a kategorii; startovní číslo systém navrhne (nejbližší volné ve
 * startovní řadě kategorie, `onsite-bib-core.ts`) a pokladní ho smí přepsat. Číslo se rezervuje už při
 * vytvoření prodejky (řádek přihlášky s číslem, zamčený ve startovce); storno nezaplacené
 * prodejky přihlášku zruší a číslo uvolní. Startovné je cena termínu „na místě“ (Q314).
 */
import { z } from "zod";

import { isCountryCode } from "@/lib/runner/nationality";

import { ONSITE_BIB_MAX } from "./onsite-bib-core";

export { ONSITE_BIB_MAX };
/** Autor platby v mcvv_platba (VARCHAR(8)) u zaplacené dohlášky z pokladny. */
export const ONSITE_PAYMENT_AUTHOR = "pokladna";

/** E-mail ve formuláři dohlášky: prázdný (nepovinný) nebo platná adresa – stejně jako server. */
export function isOnsiteEmail(value: string): boolean {
  const trimmed = value.trim();
  return trimmed === "" || (trimmed.length <= 128 && z.email().safeParse(trimmed).success);
}

/** Id běžce v číselníku (cis_bezec): rok narození + číslice pohlaví (0–4 muž, 5–9 žena) + pořadí. */
export const RUNNER_ID_PATTERN = /^\d{8}$/;

const flag = z
  .enum(["0", "1"])
  .optional()
  .transform((value) => value === "1");

const optionalEmail = z
  .string()
  .trim()
  .max(128)
  .optional()
  .default("")
  .refine((value) => value === "" || z.email().safeParse(value).success);

export const onsiteEntrySchema = z.object({
  firstName: z.string().trim().min(1).max(50),
  lastName: z.string().trim().min(1).max(50),
  birthYear: z.coerce.number().int().min(1900).max(2100),
  sex: z.enum(["M", "F"]),
  categoryId: z.string().trim().length(1),
  clubName: z.string().trim().max(50).optional().default(""),
  nationality: z
    .string()
    .trim()
    .toUpperCase()
    .refine((value) => isCountryCode(value)),
  /** Prázdné = automaticky nejbližší volné číslo ve startovní řadě kategorie. */
  bib: z.preprocess(
    (value) => (typeof value === "string" && value.trim() === "" ? undefined : value),
    z.coerce.number().int().min(1).max(ONSITE_BIB_MAX).optional(),
  ),
  /** "1" = pokladní nechal navržené číslo beze změny (při uložení se vybere znovu pod zámkem). */
  bibAuto: flag,
  /**
   * "1" = pokladní potvrdila varování k ručně zadanému číslu (mimo okno kategorie, rezerva
   * speciálního startu…, A5). Bez potvrzení server číslo s varováním odmítne.
   */
  bibConfirm: flag,
  /** "1" = druhé potvrzení čísla mimo rezervu kategorie (dvojí potvrzení, zadní vrátka). */
  bibReserveConfirm: flag.optional(),
  /**
   * Vybraný běžec z evidence (našeptávač, A6); prázdné = párování podle jména a roku
   * (`resolveRunner`, jako u běžných přihlášek).
   */
  runnerId: z
    .string()
    .trim()
    .optional()
    .default("")
    .refine((value) => value === "" || RUNNER_ID_PATTERN.test(value)),
  /** "1" = založit nového běžce, i když v evidenci je stejné jméno a rok (jmenovec). */
  newRunner: flag,
  /** Nepovinný e-mail běžce (doklad / potvrzení); prázdný = přihláška bez e-mailu. */
  email: optionalEmail,
  /**
   * E-mail pro účtenku prodejky (#223). Formulář ho předvyplní e-mailem běžce, pokladní ho smí
   * změnit nebo smazat; prázdný = prodejka bez e-mailu (účtenka se pak neposílá).
   */
  receiptEmail: optionalEmail,
  /** Jazyk účtenky (cs | en | de | pl | uk); neznámý nebo prázdný = cs. */
  receiptLocale: z.string().trim().max(5).optional().default(""),
});

export type OnsiteEntryInput = z.infer<typeof onsiteEntrySchema>;

export type OnsiteEntryField =
  "name" | "birthYear" | "sex" | "category" | "nationality" | "bib" | "email" | "receiptEmail";

export type OnsiteEntryParse =
  { ok: true; data: OnsiteEntryInput } | { ok: false; error: "invalid"; field: OnsiteEntryField };

const FIELD_OF: Record<string, OnsiteEntryField> = {
  firstName: "name",
  lastName: "name",
  clubName: "name",
  birthYear: "birthYear",
  sex: "sex",
  categoryId: "category",
  nationality: "nationality",
  bib: "bib",
  bibAuto: "bib",
  bibConfirm: "bib",
  bibReserveConfirm: "bib",
  runnerId: "name",
  newRunner: "name",
  email: "email",
  receiptEmail: "receiptEmail",
  receiptLocale: "receiptEmail",
};

/**
 * E-mail pro účtenku ve formuláři dohlášky: dokud ho pokladní nezměnil (`override` null),
 * kopíruje e-mail běžce; po ruční změně (i smazání na prázdný) platí hodnota pokladní.
 */
export function onsiteReceiptEmail(entryEmail: string, override: string | null): string {
  return override ?? entryEmail;
}

export function parseOnsiteEntryInput(raw: Record<string, unknown>): OnsiteEntryParse {
  const result = onsiteEntrySchema.safeParse(raw);
  if (result.success) return { ok: true, data: result.data };
  const first = String(result.error.issues[0]?.path[0] ?? "");
  return { ok: false, error: "invalid", field: FIELD_OF[first] ?? "name" };
}

/** Název řádku prodejky (snímek, max. 80 znaků): „Dohláška na místě – Novák Jan, M, č. 123“. */
export function onsiteSaleLineName(
  label: string,
  runnerName: string,
  categoryName: string,
  bib: number,
): string {
  const suffix = `, ${categoryName}, č. ${bib}`;
  const head = `${label} – `;
  const room = Math.max(1, 80 - head.length - suffix.length);
  const name = runnerName.trim().replace(/\s+/g, " ");
  return `${head}${name.length > room ? `${name.slice(0, room - 1)}…` : name}${suffix}`;
}

/** Text pro název řádku prodejky (ukládá se česky, jako ostatní položky ceníku). */
export const ONSITE_SALE_LINE_LABEL = "Dohláška na místě";
