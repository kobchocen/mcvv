/**
 * Výběr příjemců sezónních e-mailů ročníku (čistá logika bez DB a sítě).
 *
 * Pravidlo Pavla (13. 12. 2026), stejné pro e-mail o fotkách, vánoční a silvestrovský e-mail:
 * příjemce je jen běžec s výsledkem v cíli ročníku (DNF ne), který má spárovaný účet s ověřeným
 * e-mailem (User.runnerId + emailVerified). E-mail jde na adresu účtu a vždy je o jednom běžci.
 * Adresy z přihlášek ani sdílené adresy se nepoužívají. Adresy s příznakem „neposílat“
 * (souhlas na účtu / poslední přihláška, odhlášení z newsletteru) se vynechají a už zařazené
 * (dedupe klíč ve frontě) se přeskočí.
 */
import { createHash } from "node:crypto";

import { normalizeEmail } from "@/lib/newsletter/core";

export type FinisherParticipant = { runnerId: string; name: string };

/** Účet spárovaný s běžcem (User.email, User.emailVerified, User.runnerId). */
export type FinisherAccount = {
  email: string;
  emailVerified: Date | string | boolean | null;
  runnerId: string | null;
};

export type FinisherRecipient = {
  /** Adresa účtu spárovaného běžce (normalizovaná). */
  email: string;
  runnerId: string;
  name: string;
};

export type FinisherRecipientTotals = {
  /** Všichni běžci s výsledkem v cíli ročníku. */
  participants: number;
  /** Běžci v cíli se spárovaným ověřeným účtem (před vynecháním opt-outu a zařazených). */
  paired: number;
  /** Běžci v cíli bez spárovaného ověřeného účtu: e-mail nedostanou. */
  unpaired: number;
  /** Spárovaní běžci, které kampaň sama vyřadila (např. bez fotky). */
  skippedByCampaign: number;
  skippedOptOut: number;
  skippedAlreadyQueued: number;
  /** E-maily k odeslání (po všech vynecháních). */
  toSend: number;
};

export type FinisherRecipientPlan = {
  /** Příjemci bez opt-outu (i už zařazení) – zdroj vzorků pro test. */
  eligible: FinisherRecipient[];
  toSend: FinisherRecipient[];
  totals: FinisherRecipientTotals;
};

export function isEmailVerified(value: FinisherAccount["emailVerified"]): boolean {
  if (value instanceof Date) return !Number.isNaN(value.getTime());
  if (typeof value === "string") return value.trim().length > 0;
  return value === true;
}

/** Běžec → normalizovaná adresa jeho spárovaného účtu s ověřeným e-mailem. */
export function pairedAccountEmails(accounts: readonly FinisherAccount[]): Map<string, string> {
  const out = new Map<string, string>();
  for (const account of accounts) {
    const email = normalizeEmail(account.email);
    if (!email || !account.runnerId || !isEmailVerified(account.emailVerified)) continue;
    out.set(account.runnerId, email);
  }
  return out;
}

function asEmailSet(values: Iterable<string>): Set<string> {
  const out = new Set<string>();
  for (const value of values) {
    const email = normalizeEmail(value);
    if (email) out.add(email);
  }
  return out;
}

export function planFinisherRecipients(input: {
  /** Běžci s výsledkem v cíli ročníku (DNF se nepředává). */
  participants: readonly FinisherParticipant[];
  /** Účty spárované s běžci; bere se jen ověřený e-mail. */
  accounts: readonly FinisherAccount[];
  optOutEmails: Iterable<string>;
  alreadyQueuedEmails: Iterable<string>;
  /** Volitelné vyřazení kampaní (např. e-mail o fotkách jen s fotkou); true = posílat. */
  include?: (recipient: FinisherRecipient) => boolean;
}): FinisherRecipientPlan {
  const totals: FinisherRecipientTotals = {
    participants: 0,
    paired: 0,
    unpaired: 0,
    skippedByCampaign: 0,
    skippedOptOut: 0,
    skippedAlreadyQueued: 0,
    toSend: 0,
  };
  const optOut = asEmailSet(input.optOutEmails);
  const alreadyQueued = asEmailSet(input.alreadyQueuedEmails);
  const paired = pairedAccountEmails(input.accounts);
  const byEmail = new Map<string, FinisherRecipient>();
  const seen = new Set<string>();
  for (const participant of input.participants) {
    if (seen.has(participant.runnerId)) continue;
    seen.add(participant.runnerId);
    totals.participants += 1;
    const email = paired.get(participant.runnerId);
    if (!email) {
      totals.unpaired += 1;
      continue;
    }
    totals.paired += 1;
    const recipient = { email, runnerId: participant.runnerId, name: participant.name };
    if (input.include && !input.include(recipient)) {
      totals.skippedByCampaign += 1;
      continue;
    }
    // User.email i User.runnerId jsou unikátní: jedna adresa = jeden běžec.
    byEmail.set(email, recipient);
  }

  const eligible: FinisherRecipient[] = [];
  const toSend: FinisherRecipient[] = [];
  for (const email of [...byEmail.keys()].sort()) {
    const recipient = byEmail.get(email)!;
    if (optOut.has(email)) {
      totals.skippedOptOut += 1;
      continue;
    }
    eligible.push(recipient);
    if (alreadyQueued.has(email)) {
      totals.skippedAlreadyQueued += 1;
      continue;
    }
    toSend.push(recipient);
  }
  totals.toSend = toSend.length;
  return { eligible, toSend, totals };
}

/** Vzorek pro test: konkrétní běžec, jinak první příjemce. */
export function pickPreviewRecipient<T extends { runnerId: string }>(
  recipients: readonly T[],
  runnerId?: string,
): T | null {
  if (runnerId) return recipients.find((r) => r.runnerId === runnerId) ?? null;
  return recipients[0] ?? null;
}

/** Klíč proti dvojímu zařazení: „<prefix>:<rok>:<hash adresy>“ (max. 120 znaků). */
export function campaignDedupeKey(prefix: string, year: number, email: string): string | null {
  const normalized = normalizeEmail(email);
  if (!normalized) return null;
  const digest = createHash("sha256").update(normalized).digest("hex").slice(0, 40);
  return `${prefix}:${year}:${digest}`;
}

/** Klíč testovacího e-mailu (každý test je nový záznam ve frontě). */
export function campaignPreviewDedupeKey(
  prefix: string,
  year: number,
  adminEmail: string,
  nonce: string,
): string | null {
  const normalized = normalizeEmail(adminEmail);
  if (!normalized) return null;
  const digest = createHash("sha256").update(`${normalized}:${nonce}`).digest("hex").slice(0, 40);
  return `${prefix}-preview:${year}:${digest}`;
}
