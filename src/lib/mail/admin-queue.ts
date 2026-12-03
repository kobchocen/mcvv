import type { MailKind, MailQueueStatus, Prisma } from "@prisma/client";

/** Stavy fronty v /admin/maily (stejné pořadí jako ve filtru). */
export const MAIL_STATUSES = ["pending", "sending", "sent", "failed"] as const;

/** Typy e-mailů ve filtru (pořadí v UI). */
export const MAIL_KINDS = [
  "confirmation",
  "reminder",
  "message",
  "contact",
  "summary",
  "alert",
  "auth",
  "other",
] as const;

export type MailStatusFilter = (typeof MAIL_STATUSES)[number];
export type MailKindFilter = (typeof MAIL_KINDS)[number];

export const MAIL_PAGE_SIZE = 50;

export type MailFilters = {
  status: MailStatusFilter | null;
  kind: MailKindFilter | null;
  q: string;
  page: number;
};

export type MailSearchParams = {
  stav?: string;
  typ?: string;
  q?: string;
  strana?: string;
};

/** Pole načítaná do přehledu – bez HTML těla. */
export const MAIL_LIST_SELECT = {
  id: true,
  kind: true,
  toEmail: true,
  replyTo: true,
  subject: true,
  text: true,
  dedupeKey: true,
  status: true,
  attempts: true,
  lastError: true,
  providerId: true,
  sentAt: true,
  createdAt: true,
} satisfies Prisma.MailQueueSelect;

export type MailQueueListRow = Prisma.MailQueueGetPayload<{ select: typeof MAIL_LIST_SELECT }>;

export type AdminMailView = {
  id: number;
  kind: MailKind;
  toEmail: string;
  replyTo: string | null;
  subject: string;
  /** Čistý text; u `auth` vždy `null`. */
  text: string | null;
  bodyHidden: boolean;
  dedupeKey: string | null;
  status: MailQueueStatus;
  attempts: number;
  lastError: string | null;
  providerId: string | null;
  sentAt: Date | null;
  createdAt: Date;
};

function isStatus(value: string | undefined): value is MailStatusFilter {
  return MAIL_STATUSES.includes(value as MailStatusFilter);
}

function isKind(value: string | undefined): value is MailKindFilter {
  return MAIL_KINDS.includes(value as MailKindFilter);
}

export function parseMailFilters(sp: MailSearchParams): MailFilters {
  return {
    status: isStatus(sp.stav) ? sp.stav : null,
    kind: isKind(sp.typ) ? sp.typ : null,
    q: (sp.q ?? "").trim().slice(0, 120),
    page: Math.max(1, Number.parseInt(sp.strana ?? "", 10) || 1),
  };
}

export function mailWhere(filters: MailFilters): Prisma.MailQueueWhereInput {
  return {
    ...(filters.status ? { status: filters.status } : {}),
    ...(filters.kind ? { kind: filters.kind } : {}),
    ...(filters.q
      ? {
          OR: [{ toEmail: { contains: filters.q } }, { subject: { contains: filters.q } }],
        }
      : {}),
  };
}

/** Query string filtru (bez stránky) pro odkazy stránkování. */
export function mailQuery(filters: MailFilters): Record<string, string> {
  return {
    ...(filters.status ? { stav: filters.status } : {}),
    ...(filters.kind ? { typ: filters.kind } : {}),
    ...(filters.q ? { q: filters.q } : {}),
  };
}

/**
 * Připraví záznam pro administraci: HTML se nikdy nepředává a u přihlašovacích
 * e-mailů (`kind === "auth"`) se tělo vždy vyrediguje.
 */
export function toAdminMailView(row: MailQueueListRow & { html?: string | null }): AdminMailView {
  const hidden = row.kind === "auth";
  return {
    id: row.id,
    kind: row.kind,
    toEmail: row.toEmail,
    replyTo: row.replyTo,
    subject: row.subject,
    text: hidden ? null : row.text,
    bodyHidden: hidden,
    dedupeKey: row.dedupeKey,
    status: row.status,
    attempts: row.attempts,
    lastError: row.lastError,
    providerId: row.providerId,
    sentAt: row.sentAt,
    createdAt: row.createdAt,
  };
}
