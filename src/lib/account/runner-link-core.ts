/**
 * Propojení účtu (`mcvv_user`) s ID běžce – čistá logika bez databáze.
 * Auto-spárování, validace žádostí / schvalování a přesun vazeb při sloučení
 * nebo změně id běžce.
 */
import { ENTRY_STATUS } from "@/lib/entries/status-codes";

export const RUNNER_ID_RE = /^\d{8}$/;
export const RUNNER_CLAIM_NOTE_MAX = 255;

export function isRunnerId(value: string): boolean {
  return RUNNER_ID_RE.test(value);
}

export function normalizeEmail(email: string): string {
  return email.trim().toLowerCase();
}

export function birthYearOfRunner(id: string): string {
  return id.slice(0, 4);
}

export type AutoPairUser = {
  id: number;
  email: string;
  emailVerified: Date | string | null;
  runnerId: string | null;
};

export type AutoPairRegistration = {
  email: string | null;
  status: number | null;
  runnerIds: readonly string[];
};

export type AutoPairMatch = {
  userId: number;
  email: string;
  runnerId: string;
};

export type AutoPairPreview = {
  matches: AutoPairMatch[];
};

/**
 * Navrhne auto-spárování: jen ověřené účty bez `runnerId`, které historicky
 * přihlašovaly vždy a jen právě jednoho stejného běžce (stornované přihlášky
 * se ignorují). Běžec musí existovat, nesmí být už přiřazený a v téže dávce
 * na něj nesmí aspirovat víc účtů. Idempotentní vzhledem k už spárovaným.
 */
export function previewAutoPair(input: {
  users: readonly AutoPairUser[];
  registrations: readonly AutoPairRegistration[];
  existingRunnerIds: ReadonlySet<string>;
  takenRunnerIds: ReadonlySet<string>;
}): AutoPairPreview {
  const runnersByEmail = new Map<string, Set<string>>();
  for (const registration of input.registrations) {
    if (!registration.email) continue;
    if (registration.status === ENTRY_STATUS.cancelled) continue;
    const email = normalizeEmail(registration.email);
    let runners = runnersByEmail.get(email);
    if (!runners) {
      runners = new Set();
      runnersByEmail.set(email, runners);
    }
    for (const runnerId of registration.runnerIds) {
      if (runnerId) runners.add(runnerId);
    }
  }

  const proposed = new Map<string, AutoPairMatch[]>();
  for (const user of input.users) {
    if (user.runnerId) continue;
    if (!user.emailVerified) continue;
    const email = normalizeEmail(user.email);
    const runners = runnersByEmail.get(email);
    if (!runners || runners.size !== 1) continue;
    const runnerId = [...runners][0];
    if (!input.existingRunnerIds.has(runnerId)) continue;
    if (input.takenRunnerIds.has(runnerId)) continue;
    const list = proposed.get(runnerId) ?? [];
    list.push({ userId: user.id, email: user.email, runnerId });
    proposed.set(runnerId, list);
  }

  const matches: AutoPairMatch[] = [];
  for (const list of proposed.values()) {
    if (list.length === 1) matches.push(list[0]);
  }
  matches.sort((a, b) => a.userId - b.userId);
  return { matches };
}

export type ClaimRequestError =
  | "unauthenticated"
  | "invalid_id"
  | "already_linked"
  | "pending"
  | "not_found"
  | "taken"
  | "note_too_long";

export function validateClaimRequest(input: {
  user: { runnerId: string | null; requestedRunnerId: string | null } | null;
  runnerId: string;
  runnerExists: boolean;
  taken: boolean;
  note?: string | null;
}): { ok: true; runnerId: string; note: string | null } | { ok: false; error: ClaimRequestError } {
  if (!input.user) return { ok: false, error: "unauthenticated" };
  if (!isRunnerId(input.runnerId)) return { ok: false, error: "invalid_id" };
  if (input.user.runnerId) return { ok: false, error: "already_linked" };
  if (input.user.requestedRunnerId) return { ok: false, error: "pending" };
  if (!input.runnerExists) return { ok: false, error: "not_found" };
  if (input.taken) return { ok: false, error: "taken" };
  const note = (input.note ?? "").trim();
  if (note.length > RUNNER_CLAIM_NOTE_MAX) return { ok: false, error: "note_too_long" };
  return { ok: true, runnerId: input.runnerId, note: note || null };
}

export type ApproveClaimError = "not_found" | "taken" | "no_request" | "runner_missing";

export function validateApproveClaim(input: {
  user: { runnerId: string | null; requestedRunnerId: string | null } | null;
  runnerExists: boolean;
  takenByOther: boolean;
}): { ok: true; runnerId: string } | { ok: false; error: ApproveClaimError } {
  if (!input.user) return { ok: false, error: "not_found" };
  if (!input.user.requestedRunnerId || !isRunnerId(input.user.requestedRunnerId)) {
    return { ok: false, error: "no_request" };
  }
  if (!input.runnerExists) return { ok: false, error: "runner_missing" };
  if (input.takenByOther) return { ok: false, error: "taken" };
  return { ok: true, runnerId: input.user.requestedRunnerId };
}

export type ManualAssignError = "not_found" | "invalid_id" | "runner_missing" | "taken";

export function validateManualAssign(input: {
  user: { id: number; runnerId: string | null } | null;
  runnerId: string;
  runnerExists: boolean;
  takenByUserId: number | null;
}): { ok: true; runnerId: string } | { ok: false; error: ManualAssignError } {
  if (!input.user) return { ok: false, error: "not_found" };
  if (!isRunnerId(input.runnerId)) return { ok: false, error: "invalid_id" };
  if (!input.runnerExists) return { ok: false, error: "runner_missing" };
  if (input.takenByUserId != null && input.takenByUserId !== input.user.id) {
    return { ok: false, error: "taken" };
  }
  return { ok: true, runnerId: input.runnerId };
}

export type UserRunnerLinkRow = {
  id: number;
  runnerId: string | null;
  requestedRunnerId: string | null;
};

export type UserRunnerLinkUpdate = {
  id: number;
  runnerId: string | null;
  requestedRunnerId: string | null;
  clearClaim: boolean;
};

/**
 * Přesun vazeb při sloučení / změně id běžce. Pokud má cílový běžec už jiného
 * vlastníka, zdrojovému účtu se `runnerId` uvolní (žádná kolize unikátního indexu).
 * Žádosti na zaniklé id se přepíšou na nové; když účet cílového běžce už vlastní,
 * žádost se zruší.
 */
export function planUserRunnerRelink(
  fromId: string,
  toId: string,
  users: readonly UserRunnerLinkRow[],
): UserRunnerLinkUpdate[] {
  const targetOwner = users.find((user) => user.runnerId === toId) ?? null;
  const updates: UserRunnerLinkUpdate[] = [];
  for (const user of users) {
    let runnerId = user.runnerId;
    let requestedRunnerId = user.requestedRunnerId;
    let changed = false;
    if (user.runnerId === fromId) {
      runnerId = targetOwner && targetOwner.id !== user.id ? null : toId;
      changed = true;
    }
    if (user.requestedRunnerId === fromId) {
      requestedRunnerId = toId;
      changed = true;
    }
    if (requestedRunnerId && requestedRunnerId === runnerId) {
      requestedRunnerId = null;
      changed = true;
    }
    if (!changed) continue;
    updates.push({
      id: user.id,
      runnerId,
      requestedRunnerId,
      clearClaim: requestedRunnerId == null && user.requestedRunnerId != null,
    });
  }
  return updates;
}
