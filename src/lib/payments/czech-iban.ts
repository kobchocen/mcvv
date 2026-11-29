/**
 * Český účet (předčíslí-číslo/kód banky) → IBAN CZ a ověření kontrolních číslic.
 */
import { parseCzechAccount } from "@/lib/payments/refund-export";

/** ISO 7064 mod 97-10 po číslicích (IBAN je delší než Number.MAX_SAFE_INTEGER). */
export function ibanMod97(digits: string): number {
  let remainder = 0;
  for (const char of digits) {
    const n = Number(char);
    if (!Number.isInteger(n)) return -1;
    remainder = (remainder * 10 + n) % 97;
  }
  return remainder;
}

function expandIbanLetters(value: string): string {
  return value.replace(/[A-Z]/g, (letter) => String(letter.charCodeAt(0) - 55));
}

/** IBAN bez mezer, velká písmena. */
export function compactIban(raw: string): string {
  return raw.replaceAll(/\s+/g, "").toUpperCase();
}

/** CZ IBAN po 4 znacích mezerou (zobrazovací tvar). */
export function formatIban(iban: string): string {
  return compactIban(iban)
    .replace(/(.{4})/g, "$1 ")
    .trim();
}

/** Kontrola IBAN (přesun prefixu na konec, písmena → čísla, zbytek po 97 je 1). */
export function isValidIban(raw: string): boolean {
  const iban = compactIban(raw);
  if (!/^[A-Z]{2}\d{2}[A-Z0-9]{10,30}$/.test(iban)) return false;
  const rearranged = iban.slice(4) + iban.slice(0, 4);
  return ibanMod97(expandIbanLetters(rearranged)) === 1;
}

/**
 * Převede „2700938285/2010“ nebo „19-2000145399/0800“ na CZ IBAN.
 * Už zadaný platný CZ IBAN vrátí v kompaktním tvaru. Jinak null.
 */
export function czechAccountToIban(raw: string | null | undefined): string | null {
  if (!raw) return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  const compact = compactIban(trimmed);
  if (compact.startsWith("CZ")) {
    return isValidIban(compact) ? compact : null;
  }
  const parsed = parseCzechAccount(trimmed);
  if (!parsed) return null;
  const bban = `${parsed.bank}${parsed.prefix.padStart(6, "0")}${parsed.number.padStart(10, "0")}`;
  const check = 98 - ibanMod97(`${bban}${expandIbanLetters("CZ")}00`);
  if (check < 1 || check > 97) return null;
  const iban = `CZ${String(check).padStart(2, "0")}${bban}`;
  return isValidIban(iban) ? iban : null;
}
