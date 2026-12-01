/**
 * Databázové operace propojení účtu s ID běžce.
 */
import { ENTRY_STATUS } from "@/lib/entries/status-codes";
import { prisma } from "@/lib/db/client";
import {
  isRunnerId,
  normalizeEmail,
  previewAutoPair,
  type AutoPairMatch,
  type AutoPairPreview,
} from "@/lib/account/runner-link-core";
import {
  groupSuggestedRunnersByEmail,
  unpairedAccountsWithYearEntries,
  type AccountLinkRecord,
  type RegistrationRunnerLine,
  type SuggestedLinkRunner,
  type UnpairedYearAccount,
} from "@/lib/admin/account-link-status";

export type LinkedRunner = {
  id: string;
  name: string;
};

export type AccountRunnerLink = {
  runner: LinkedRunner | null;
  requested: LinkedRunner | null;
  requestedAt: Date | null;
  note: string | null;
};

export async function loadAccountRunnerLink(userId: number): Promise<AccountRunnerLink> {
  const account = await prisma.user.findUnique({
    where: { id: userId },
    select: {
      runnerId: true,
      requestedRunnerId: true,
      runnerClaimRequestedAt: true,
      runnerClaimNote: true,
    },
  });
  if (!account) {
    return { runner: null, requested: null, requestedAt: null, note: null };
  }
  const ids = [account.runnerId, account.requestedRunnerId].filter((id): id is string => !!id);
  const runners = ids.length
    ? await prisma.runner.findMany({
        where: { id: { in: ids } },
        select: { id: true, name: true },
      })
    : [];
  const byId = new Map(runners.map((runner) => [runner.id, runner]));
  return {
    runner: account.runnerId
      ? (byId.get(account.runnerId) ?? { id: account.runnerId, name: account.runnerId })
      : null,
    requested: account.requestedRunnerId
      ? (byId.get(account.requestedRunnerId) ?? {
          id: account.requestedRunnerId,
          name: account.requestedRunnerId,
        })
      : null,
    requestedAt: account.runnerClaimRequestedAt,
    note: account.runnerClaimNote,
  };
}

export async function runnerExists(runnerId: string): Promise<boolean> {
  if (!isRunnerId(runnerId)) return false;
  const row = await prisma.runner.findUnique({ where: { id: runnerId }, select: { id: true } });
  return !!row;
}

export async function userIdLinkedToRunner(runnerId: string): Promise<number | null> {
  const row = await prisma.user.findUnique({
    where: { runnerId },
    select: { id: true },
  });
  return row?.id ?? null;
}

export async function countPendingRunnerClaims(): Promise<number> {
  return prisma.user.count({ where: { requestedRunnerId: { not: null } } });
}

export type PendingRunnerClaim = {
  userId: number;
  userName: string;
  userEmail: string;
  requestedRunnerId: string;
  runnerName: string;
  requestedAt: Date | null;
  note: string | null;
  enteredRequestedRunner: boolean;
};

export async function loadPendingRunnerClaims(): Promise<PendingRunnerClaim[]> {
  const rows = await prisma.user.findMany({
    where: { requestedRunnerId: { not: null } },
    orderBy: [{ runnerClaimRequestedAt: "asc" }, { id: "asc" }],
    select: {
      id: true,
      name: true,
      email: true,
      requestedRunnerId: true,
      runnerClaimRequestedAt: true,
      runnerClaimNote: true,
    },
  });
  const runnerIds = [
    ...new Set(rows.map((row) => row.requestedRunnerId).filter((id): id is string => !!id)),
  ];
  const runners = runnerIds.length
    ? await prisma.runner.findMany({
        where: { id: { in: runnerIds } },
        select: { id: true, name: true },
      })
    : [];
  const nameById = new Map(runners.map((runner) => [runner.id, runner.name]));
  const entered = await loadEnteredPairs(
    rows.map((row) => ({ email: row.email, runnerId: row.requestedRunnerId })),
  );
  return rows
    .filter((row) => row.requestedRunnerId)
    .map((row) => ({
      userId: row.id,
      userName: row.name,
      userEmail: row.email,
      requestedRunnerId: row.requestedRunnerId!,
      runnerName: nameById.get(row.requestedRunnerId!) ?? row.requestedRunnerId!,
      requestedAt: row.runnerClaimRequestedAt,
      note: row.runnerClaimNote,
      enteredRequestedRunner: entered.has(enteredKey(row.email, row.requestedRunnerId!)),
    }));
}

function enteredKey(email: string, runnerId: string): string {
  return `${normalizeEmail(email)}|${runnerId}`;
}

async function loadEnteredPairs(
  pairs: readonly { email: string; runnerId: string | null }[],
): Promise<Set<string>> {
  const emails = [...new Set(pairs.map((pair) => pair.email).filter(Boolean))];
  if (emails.length === 0) return new Set();
  const registrations = await prisma.registration.findMany({
    where: {
      email: { in: emails },
      OR: [{ status: { not: ENTRY_STATUS.cancelled } }, { status: null }],
    },
    select: { email: true, lines: { select: { runnerId: true } } },
  });
  const keys = new Set<string>();
  for (const registration of registrations) {
    if (!registration.email) continue;
    for (const line of registration.lines) {
      keys.add(enteredKey(registration.email, line.runnerId));
    }
  }
  return keys;
}

export async function previewAutoPairFromDb(): Promise<
  AutoPairPreview & { examples: AutoPairMatch[] }
> {
  const preview = await computeAutoPairPreview();
  return { matches: preview.matches, examples: preview.matches.slice(0, 8) };
}

export async function applyAutoPairFromDb(): Promise<{ count: number; matches: AutoPairMatch[] }> {
  const preview = await computeAutoPairPreview();
  if (preview.matches.length === 0) return { count: 0, matches: [] };
  await prisma.$transaction(async (tx) => {
    for (const match of preview.matches) {
      const current = await tx.user.findUnique({
        where: { id: match.userId },
        select: { runnerId: true },
      });
      if (current?.runnerId) continue;
      const taken = await tx.user.findUnique({
        where: { runnerId: match.runnerId },
        select: { id: true },
      });
      if (taken) continue;
      await tx.user.update({
        where: { id: match.userId },
        data: {
          runnerId: match.runnerId,
          requestedRunnerId: null,
          runnerClaimRequestedAt: null,
          runnerClaimNote: null,
        },
      });
    }
  });
  return { count: preview.matches.length, matches: preview.matches };
}

async function computeAutoPairPreview(): Promise<AutoPairPreview> {
  const [users, taken, registrations] = await Promise.all([
    prisma.user.findMany({
      where: { runnerId: null, emailVerified: { not: null } },
      select: { id: true, email: true, emailVerified: true, runnerId: true },
    }),
    prisma.user.findMany({
      where: { runnerId: { not: null } },
      select: { runnerId: true },
    }),
    prisma.registration.findMany({
      select: {
        email: true,
        status: true,
        lines: { select: { runnerId: true } },
      },
    }),
  ]);
  const runnerIds = new Set<string>();
  for (const registration of registrations) {
    if (registration.status === ENTRY_STATUS.cancelled) continue;
    for (const line of registration.lines) runnerIds.add(line.runnerId);
  }
  const existing = runnerIds.size
    ? await prisma.runner.findMany({
        where: { id: { in: [...runnerIds] } },
        select: { id: true },
      })
    : [];
  return previewAutoPair({
    users,
    registrations: registrations.map((registration) => ({
      email: registration.email,
      status: registration.status,
      runnerIds: registration.lines.map((line) => line.runnerId),
    })),
    existingRunnerIds: new Set(existing.map((runner) => runner.id)),
    takenRunnerIds: new Set(taken.map((row) => row.runnerId).filter((id): id is string => !!id)),
  });
}

export const CLAIM_SEARCH_LIMIT = 8;

export type ClaimRunnerHit = {
  id: string;
  name: string;
  born: string;
  lastClub: string | null;
};

/** Veřejné údaje běžce pro přihlášené (nikdy e-maily). */
export async function searchClaimableRunners(query: string): Promise<ClaimRunnerHit[]> {
  const q = query.trim();
  if (q.length < 2 || q.length > 50) return [];
  const runners = await prisma.runner.findMany({
    where: {
      OR: [
        { name: { contains: q } },
        { id: { contains: q } },
        { results: { some: { runnerName: { contains: q } } } },
        { startEntries: { some: { runnerName: { contains: q } } } },
      ],
    },
    select: { id: true, name: true },
    orderBy: { name: "asc" },
    take: CLAIM_SEARCH_LIMIT,
  });
  if (runners.length === 0) return [];
  const ids = runners.map((runner) => runner.id);
  const [starts, lines] = await Promise.all([
    prisma.startEntry.findMany({
      where: { runnerId: { in: ids } },
      select: { runnerId: true, year: true, clubName: true, club: { select: { name: true } } },
    }),
    prisma.registrationLine.findMany({
      where: { runnerId: { in: ids } },
      select: { runnerId: true, year: true, club: { select: { name: true } } },
    }),
  ]);
  const clubsByRunner = new Map<string, { year: number; name: string }[]>();
  const add = (runnerId: string, year: number, name: string | null | undefined) => {
    const trimmed = (name ?? "").trim();
    if (!trimmed) return;
    const list = clubsByRunner.get(runnerId) ?? [];
    list.push({ year, name: trimmed });
    clubsByRunner.set(runnerId, list);
  };
  for (const row of starts) add(row.runnerId, row.year, row.club?.name || row.clubName);
  for (const row of lines) add(row.runnerId, row.year, row.club?.name);
  return runners.map((runner) => {
    const clubs = (clubsByRunner.get(runner.id) ?? []).sort((a, b) => b.year - a.year);
    return {
      id: runner.id,
      name: runner.name,
      born: runner.id.slice(0, 4),
      lastClub: clubs[0]?.name ?? null,
    };
  });
}

export async function loadAccountLinksByEmails(
  emails: readonly (string | null | undefined)[],
): Promise<AccountLinkRecord[]> {
  const candidates = [
    ...new Set(
      emails.flatMap((email) => {
        if (!email?.trim()) return [];
        return [email.trim(), normalizeEmail(email)];
      }),
    ),
  ];
  if (candidates.length === 0) return [];
  const users = await prisma.user.findMany({
    where: { email: { in: candidates } },
    select: { id: true, name: true, email: true, runnerId: true, requestedRunnerId: true },
  });
  return users.map((row) => ({
    userId: row.id,
    name: row.name,
    email: row.email,
    runnerId: row.runnerId,
    requestedRunnerId: row.requestedRunnerId,
  }));
}

export async function loadUnpairedAccountsWithYearEntries(
  year: number,
): Promise<UnpairedYearAccount[]> {
  const [users, registrations] = await Promise.all([
    prisma.user.findMany({
      where: { runnerId: null },
      select: { id: true, name: true, email: true, runnerId: true, requestedRunnerId: true },
      orderBy: [{ name: "asc" }, { id: "asc" }],
    }),
    prisma.registration.findMany({
      where: {
        year,
        OR: [{ status: { not: ENTRY_STATUS.cancelled } }, { status: null }],
      },
      select: {
        email: true,
        status: true,
        lines: { select: { runnerId: true, runner: { select: { name: true } } } },
      },
    }),
  ]);
  return unpairedAccountsWithYearEntries(
    users.map((row) => ({
      userId: row.id,
      name: row.name,
      email: row.email,
      runnerId: row.runnerId,
      requestedRunnerId: row.requestedRunnerId,
    })),
    registrations.map((registration) => ({
      email: registration.email,
      status: registration.status,
      lines: registration.lines.map((line) => ({
        runnerId: line.runnerId,
        runnerName: line.runner.name,
      })),
    })),
  );
}

export async function loadSuggestedRunnersByEmails(
  emails: readonly string[],
  currentYear: number,
): Promise<Map<string, SuggestedLinkRunner[]>> {
  const candidates = [
    ...new Set(emails.flatMap((email) => [email.trim(), normalizeEmail(email)]).filter(Boolean)),
  ];
  if (candidates.length === 0) return new Map();
  const registrations = await prisma.registration.findMany({
    where: { email: { in: candidates } },
    select: {
      email: true,
      year: true,
      lines: {
        select: {
          runnerId: true,
          year: true,
          runner: { select: { name: true } },
          club: { select: { name: true } },
        },
      },
    },
  });
  const lines: RegistrationRunnerLine[] = [];
  for (const registration of registrations) {
    for (const line of registration.lines) {
      lines.push({
        email: registration.email,
        year: line.year || registration.year,
        runnerId: line.runnerId,
        runnerName: line.runner.name,
        clubName: line.club?.name ?? null,
      });
    }
  }
  return groupSuggestedRunnersByEmail(lines, currentYear);
}
