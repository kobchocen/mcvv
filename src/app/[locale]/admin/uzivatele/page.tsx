import type { Metadata } from "next";
import type { Prisma } from "@prisma/client";
import { getTranslations, setRequestLocale } from "next-intl/server";

import { ConfirmSubmitButton } from "@/components/molecules/confirm-dialog";
import { McvvAdminRoleForm } from "@/components/organisms/mcvv-admin-role-form";
import { Button } from "@/components/ui/button";
import { can, getAccess, requireSection } from "@/lib/admin/access";
import { viewAsRolesFor } from "@/lib/admin/view-as-core";
import { McvvAdminViewAsForm } from "@/components/organisms/mcvv-admin-view-as";
import {
  emptyUnverifiedRelationCounts,
  isDeletableUnverifiedUser,
} from "@/lib/admin/unverified-cleanup";
import {
  changeStartCorridor,
  changeUserRoles,
  deleteUnverifiedUserAction,
} from "@/lib/admin/users";
import { isRoleChangeMailOutcome } from "@/lib/admin/role-change-mail";
import { isUserRole, USER_ROLES, type UserRole } from "@/lib/auth/roles";
import { isStaffRoleCode, STAFF_ROLES, type StaffRole } from "@/lib/auth/staff-roles";
import {
  parseUnlinkedUsersFilter,
  parseUserRoleFilter,
  userRoleFilterWhere,
  userUnlinkedFilterWhere,
  usersListFilterQuery,
} from "@/lib/admin/users-filter";
import { countPendingRunnerClaims, loadSuggestedRunnersByEmails } from "@/lib/account/runner-link";
import { McvvAdminUserRunnerAssign } from "@/components/organisms/mcvv-admin-user-runner-assign";
import { currentRaceYear } from "@/lib/entries/year";
import { normalizeEmail } from "@/lib/account/runner-link-core";
import { prisma } from "@/lib/db/client";
import { formatDate } from "@/lib/format/date";
import { hasStartCorridorRole } from "@/lib/live/prestarter-core";
import { getRaceContext } from "@/lib/live/race-context";
import { Link, type Locale } from "@/i18n/routing";

const PAGE_SIZE = 50;

type SearchParams = {
  role?: string;
  overeno?: string;
  q?: string;
  strana?: string;
  saved?: string;
  error?: string;
  /** Výsledek e-mailu o změně role (#191). */
  mail?: string;
  /** Uložen koridor startéra (id účtu). */
  corridor?: string;
  /** Náhled role: nevybraná žádná role. */
  nahled?: string;
  /** Smazaný prázdný neověřený účet. */
  deleted?: string;
  assigned?: string;
  cleared?: string;
  /** `nesparovano=1` – jen účty bez přiřazeného běžce. */
  nesparovano?: string;
};

type PageProps = Readonly<{
  params: Promise<{ locale: string }>;
  searchParams: Promise<SearchParams>;
}>;

export async function generateMetadata({ params }: PageProps): Promise<Metadata> {
  const { locale } = await params;
  const t = await getTranslations({ locale: locale as Locale, namespace: "AdminUsers" });
  return { title: t("title") };
}

function roleKey(role: UserRole) {
  return `role_${role}` as const;
}

export default async function AdminUsersPage({ params, searchParams }: PageProps) {
  const { locale: requestedLocale } = await params;
  const locale = requestedLocale as Locale;
  setRequestLocale(locale);
  const actor = await requireSection("users", "read");
  const access = await getAccess();
  const copy = await getTranslations({ locale, namespace: "AdminUsers" });
  const viewCopy = await getTranslations({ locale, namespace: "AdminViewAs" });
  // Náhled očima jiné role: na stránku Uživatelé smí jen admin; během náhledu se nenabízí.
  const viewAsMode = access.v2 ? "v2" : "legacy";
  const viewAsRoles = access.preview
    ? []
    : viewAsRolesFor(viewAsMode).map((role) => ({
        value: role,
        label: copy(`${viewAsMode === "v2" ? "staffRole" : "role"}_${role}` as "role_admin"),
      }));
  const sp = await searchParams;

  const roleFilter = parseUserRoleFilter(sp.role, access.v2);
  const verifiedFilter = sp.overeno === "ano" || sp.overeno === "ne" ? sp.overeno : undefined;
  const q = (sp.q ?? "").trim().slice(0, 80);
  const page = Math.max(1, Number.parseInt(sp.strana ?? "", 10) || 1);
  const unlinkedOnly = parseUnlinkedUsersFilter(sp.nesparovano);

  const baseWhere: Prisma.UserWhereInput = {
    ...(userRoleFilterWhere(roleFilter) as Prisma.UserWhereInput),
    ...(verifiedFilter === "ano" ? { emailVerified: { not: null } } : {}),
    ...(verifiedFilter === "ne" ? { emailVerified: null } : {}),
    ...(q ? { OR: [{ name: { contains: q } }, { email: { contains: q } }] } : {}),
  };
  const where: Prisma.UserWhereInput = {
    ...baseWhere,
    ...userUnlinkedFilterWhere(unlinkedOnly),
  };

  const [total, unlinkedCount, users, roleCounts, audit, raceCtx, pendingClaims] =
    await Promise.all([
      prisma.user.count({ where }),
      prisma.user.count({ where: { ...baseWhere, runnerId: null } }),
      prisma.user.findMany({
        where,
        orderBy: [{ createdAt: "desc" }, { id: "desc" }],
        skip: (page - 1) * PAGE_SIZE,
        take: PAGE_SIZE,
        select: {
          id: true,
          name: true,
          email: true,
          clubName: true,
          role: true,
          startCorridor: true,
          emailVerified: true,
          createdAt: true,
          runnerId: true,
          requestedRunnerId: true,
        },
      }),
      prisma.user.groupBy({ by: ["role"], _count: { _all: true } }),
      prisma.auditLog.findMany({
        where: { action: "user.role_change" },
        orderBy: { createdAt: "desc" },
        take: 20,
      }),
      getRaceContext(),
      countPendingRunnerClaims(),
    ]);
  const secondStartFrom = raceCtx.secondStartFrom;
  const corridorSavedId = Number.parseInt(sp.corridor ?? "", 10);
  const emails = users.map((user) => user.email);
  const registrationCounts = emails.length
    ? await prisma.registration.groupBy({
        by: ["email"],
        where: { email: { in: emails } },
        _count: { _all: true },
      })
    : [];
  // Víc rolí na účet (P5): formulář jen při zapnutém permissions.v2. Granty se čtou vždy,
  // aby šel přiřadit koridor i Startérovi / Předstartérovi jako další roli (#379).
  const grantRows = users.length
    ? await prisma.userRoleGrant.findMany({
        where: { userId: { in: users.map((user) => user.id) } },
        select: { userId: true, role: true },
      })
    : [];
  const grantsByUser = new Map<number, StaffRole[]>();
  for (const row of grantRows) {
    if (!isStaffRoleCode(row.role)) continue;
    grantsByUser.set(row.userId, [...(grantsByUser.get(row.userId) ?? []), row.role]);
  }
  const countByEmail = new Map<string, number>();
  for (const row of registrationCounts) {
    const key = (row.email ?? "").toLowerCase();
    countByEmail.set(key, (countByEmail.get(key) ?? 0) + row._count._all);
  }
  const userIds = users.map((row) => row.id);
  const [threadRows, messageRows] = userIds.length
    ? await Promise.all([
        prisma.messageThread.groupBy({
          by: ["userId"],
          where: { userId: { in: userIds } },
          _count: { _all: true },
        }),
        prisma.message.groupBy({
          by: ["authorUserId"],
          where: { authorUserId: { in: userIds } },
          _count: { _all: true },
        }),
      ])
    : [[], []];
  const threadsByUser = new Map<number, number>();
  for (const row of threadRows) {
    if (row.userId != null) threadsByUser.set(row.userId, row._count._all);
  }
  const messagesByUser = new Map<number, number>();
  for (const row of messageRows) {
    if (row.authorUserId != null) messagesByUser.set(row.authorUserId, row._count._all);
  }
  const canWriteUsers = can(access, "users", "write");
  const unpairedEmails = users.filter((user) => !user.runnerId).map((user) => user.email);
  const suggestionsByEmail = canWriteUsers
    ? await loadSuggestedRunnersByEmails(unpairedEmails, (await currentRaceYear()).year)
    : new Map();
  const assignCopy = {
    assignHint: copy("linkAssignHint"),
    assignFromEntries: copy("linkAssignFromEntries"),
    assignEmpty: copy("linkAssignEmpty"),
    assign: copy("linkAssign"),
    assignMore: copy("linkAssignMore"),
    yearClub: (year: number, club: string | null) =>
      copy("linkYearClub", { year, club: club ? ` · ${club}` : "" }),
    requested: copy("linkRequested"),
    search: {
      label: copy("linkAssignManual"),
      placeholder: copy("linkAssignSearchPlaceholder"),
      empty: copy("linkAssignSearchEmpty"),
      needQuery: copy("linkAssignNeedQuery"),
      born: copy("linkAssignBorn"),
      club: copy("linkAssignClub"),
    },
  };
  const roles = (access.v2 ? STAFF_ROLES : USER_ROLES).map((role) => ({
    value: role,
    label: access.v2
      ? copy(`staffRole_${role}` as "staffRole_admin")
      : copy(roleKey(role as (typeof USER_ROLES)[number])),
  }));
  const roleLabel = (role: string) => (isUserRole(role) ? copy(roleKey(role)) : role);
  const grantLabel = (userId: number) => {
    const grants = grantsByUser.get(userId);
    if (!grants?.length) return copy("roleNone");
    return grants.map((role) => copy(`staffRole_${role}`)).join(", ");
  };
  const pages = Math.max(1, Math.ceil(total / PAGE_SIZE));
  const filterQuery = usersListFilterQuery({
    role: roleFilter?.role,
    overeno: verifiedFilter,
    q: q || undefined,
    unlinkedOnly,
  });
  const back = new URLSearchParams(
    usersListFilterQuery({
      role: roleFilter?.role,
      overeno: verifiedFilter,
      q: q || undefined,
      unlinkedOnly,
      page,
    }),
  ).toString();
  const savedId = Number.parseInt(sp.saved ?? "", 10);
  const assignedId = Number.parseInt(sp.assigned ?? "", 10);
  const clearedId = Number.parseInt(sp.cleared ?? "", 10);
  const errorKey =
    sp.error &&
    [
      "invalid_role",
      "same_role",
      "self_change",
      "last_admin",
      "unverified",
      "not_found",
      "not_deletable",
    ].includes(sp.error)
      ? (`error_${sp.error}` as const)
      : null;
  const linkErrorKey =
    !errorKey &&
    sp.error &&
    ["taken", "runner_missing", "invalid_id", "no_request"].includes(sp.error)
      ? (`linkError_${sp.error}` as const)
      : null;
  const mailKey = isRoleChangeMailOutcome(sp.mail) ? (`mail_${sp.mail}` as const) : null;

  return (
    <main className="px-4 py-12 sm:px-6 lg:px-8">
      <div className="mx-auto max-w-6xl">
        <h1 className="font-display text-3xl font-bold text-foreground dark:text-white">
          {copy("title")}
        </h1>
        <p className="mt-3 max-w-3xl text-sm leading-6 text-race-muted">{copy("intro")}</p>
        <p className="mt-3 text-sm">
          <Link
            href="/admin/uzivatele/propojeni"
            className="font-medium text-race-accent hover:underline"
          >
            {copy("linkNav")}
            {pendingClaims > 0 ? ` (${pendingClaims})` : ""}
          </Link>
        </p>
        <p className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-sm text-race-muted">
          {USER_ROLES.map((role) => (
            <span key={role}>
              {roleLabel(role)}:{" "}
              <strong className="text-foreground dark:text-white">
                {roleCounts.find((row) => row.role === role)?._count._all ?? 0}
              </strong>
            </span>
          ))}
        </p>

        {viewAsRoles.length ? (
          <McvvAdminViewAsForm
            locale={locale}
            roles={viewAsRoles}
            empty={sp.nahled === "prazdny"}
            copy={{
              title: viewCopy("title"),
              intro: viewCopy("intro"),
              mode: viewCopy(viewAsMode === "v2" ? "modeV2" : "modeLegacy"),
              submit: viewCopy("submit"),
              empty: viewCopy("empty"),
            }}
          />
        ) : null}

        {errorKey ? (
          <p role="alert" className="mt-4 text-sm text-red-600 dark:text-red-400">
            {copy(errorKey)}
          </p>
        ) : linkErrorKey ? (
          <p role="alert" className="mt-4 text-sm text-red-600 dark:text-red-400">
            {copy(linkErrorKey)}
          </p>
        ) : sp.deleted === "1" ? (
          <p role="status" className="mt-4 text-sm text-race-accent">
            {copy("deletedUnverified")}
          </p>
        ) : Number.isFinite(assignedId) ? (
          <p role="status" className="mt-4 text-sm text-race-accent">
            {copy("linkAssigned")}
          </p>
        ) : Number.isFinite(clearedId) ? (
          <p role="status" className="mt-4 text-sm text-race-accent">
            {copy("linkCleared")}
          </p>
        ) : Number.isFinite(corridorSavedId) ? (
          <p role="status" className="mt-4 text-sm text-race-accent">
            {copy("corridorSaved")}
          </p>
        ) : Number.isFinite(savedId) ? (
          <p role="status" className="mt-4 text-sm text-race-accent">
            {copy("saved")}
            {mailKey ? (
              <span
                className={
                  sp.mail === "failed" ? "text-red-600 dark:text-red-400" : "text-race-muted"
                }
              >
                {" "}
                {copy(mailKey)}
              </span>
            ) : null}
          </p>
        ) : null}

        <form className="mt-6 flex flex-wrap items-end gap-3" method="get">
          <label className="grid gap-1 text-sm">
            <span className="text-race-muted">{copy("filterRole")}</span>
            <select
              name="role"
              defaultValue={roleFilter?.role ?? ""}
              className="h-10 border border-race-line bg-race-surface px-2"
            >
              <option value="">{copy("all")}</option>
              {roles.map((role) => (
                <option key={role.value} value={role.value}>
                  {role.label}
                </option>
              ))}
            </select>
          </label>
          <label className="grid gap-1 text-sm">
            <span className="text-race-muted">{copy("filterVerified")}</span>
            <select
              name="overeno"
              defaultValue={verifiedFilter ?? ""}
              className="h-10 border border-race-line bg-race-surface px-2"
            >
              <option value="">{copy("all")}</option>
              <option value="ano">{copy("verifiedYes")}</option>
              <option value="ne">{copy("verifiedNo")}</option>
            </select>
          </label>
          <label className="grid gap-1 text-sm">
            <span className="text-race-muted">{copy("search")}</span>
            <input
              name="q"
              defaultValue={q}
              maxLength={80}
              className="h-10 w-64 border border-race-line bg-race-surface px-2"
            />
          </label>
          <label className="flex h-10 items-center gap-2 text-sm">
            <input
              type="checkbox"
              name="nesparovano"
              value="1"
              defaultChecked={unlinkedOnly}
              className="size-4 accent-race-accent"
              data-testid="users-unlinked-filter"
            />
            {copy("filterUnlinked")}
          </label>
          <Button type="submit" variant="outline" className="h-10 border-race-line bg-race-surface">
            {copy("filter")}
          </Button>
        </form>

        <p className="mt-4 text-sm text-race-muted">{copy("total", { count: total })}</p>
        {unlinkedCount > 0 && !unlinkedOnly ? (
          <p className="mt-1 text-sm text-race-muted" data-testid="users-unlinked-summary">
            {copy("unlinkedCount", { count: unlinkedCount })}{" "}
            <Link
              href={{
                pathname: "/admin/uzivatele",
                query: { ...filterQuery, nesparovano: "1" },
              }}
              className="font-medium text-race-accent hover:underline"
            >
              {copy("showUnlinked")}
            </Link>
          </p>
        ) : null}
        <div className="mt-3 overflow-x-auto">
          <table className="w-full min-w-[68rem] border-collapse text-left text-sm">
            <thead>
              <tr className="border-b border-race-line text-xs font-semibold uppercase tracking-wide text-race-dim">
                <th className="py-2 pr-3">{copy("colName")}</th>
                <th className="py-2 pr-3">{copy("colEmail")}</th>
                <th className="py-2 pr-3">{copy("colClub")}</th>
                <th className="py-2 pr-3">{copy("colRunner")}</th>
                <th className="py-2 pr-3">{copy("colVerified")}</th>
                <th className="py-2 pr-3">{copy("colCreated")}</th>
                <th className="py-2 pr-3">{copy("colRegistrations")}</th>
                <th className="py-2">{copy("colRole")}</th>
              </tr>
            </thead>
            <tbody>
              {users.map((user) => (
                <tr
                  key={user.id}
                  className={
                    user.id === savedId ||
                    user.id === corridorSavedId ||
                    user.id === assignedId ||
                    user.id === clearedId
                      ? "border-b border-race-line/40 bg-race-accent/10"
                      : "border-b border-race-line/40"
                  }
                  data-testid={`user-row-${user.id}`}
                >
                  <td className="py-2.5 pr-3 font-medium">{user.name}</td>
                  <td className="py-2.5 pr-3">{user.email}</td>
                  <td className="py-2.5 pr-3">{user.clubName ?? ""}</td>
                  <td className="py-2.5 pr-3">
                    {user.runnerId ? (
                      <Link
                        href={{ pathname: "/bezec/[id]", params: { id: user.runnerId } }}
                        className="font-medium text-race-accent hover:underline"
                      >
                        {user.runnerId}
                      </Link>
                    ) : (
                      <div className="grid gap-1">
                        {user.requestedRunnerId ? (
                          <span className="text-race-muted">
                            {copy("linkPendingShort")}: {user.requestedRunnerId}
                          </span>
                        ) : null}
                        {canWriteUsers ? (
                          <McvvAdminUserRunnerAssign
                            userId={user.id}
                            requestedRunnerId={user.requestedRunnerId}
                            suggestions={suggestionsByEmail.get(normalizeEmail(user.email)) ?? []}
                            back={back}
                            returnTo="users"
                            copy={assignCopy}
                          />
                        ) : user.requestedRunnerId ? null : (
                          "—"
                        )}
                      </div>
                    )}
                  </td>
                  <td className="py-2.5 pr-3">
                    {user.emailVerified ? copy("verifiedYes") : copy("verifiedNo")}
                  </td>
                  <td className="py-2.5 pr-3">{formatDate(user.createdAt, locale)}</td>
                  <td className="py-2.5 pr-3">{countByEmail.get(user.email.toLowerCase()) ?? 0}</td>
                  <td className="py-2">
                    {access.v2 ? (
                      user.id === actor.id ? (
                        <span title={copy("selfHint")}>
                          {grantLabel(user.id)} ({copy("you")})
                        </span>
                      ) : (
                        <details data-testid={`roles-form-${user.id}`}>
                          <summary className="cursor-pointer text-xs font-semibold text-race-accent">
                            {copy("multiTitle")}: {grantLabel(user.id)}
                          </summary>
                          <form action={changeUserRoles} className="mt-2 grid gap-1">
                            <input type="hidden" name="userId" value={user.id} />
                            <input type="hidden" name="back" value={back} />
                            {STAFF_ROLES.map((role) => (
                              <label key={role} className="flex items-center gap-2 text-xs">
                                <input
                                  type="checkbox"
                                  name="roles"
                                  value={role}
                                  defaultChecked={
                                    grantsByUser.get(user.id)?.includes(role) ?? false
                                  }
                                />
                                {copy(`staffRole_${role}`)}
                              </label>
                            ))}
                            <p className="max-w-xs text-xs text-race-muted">{copy("multiHint")}</p>
                            <Button
                              type="submit"
                              variant="outline"
                              className="h-9 w-fit border-race-line bg-race-surface px-3 text-xs"
                            >
                              {copy("multiSave")}
                            </Button>
                          </form>
                        </details>
                      )
                    ) : user.id === actor.id ? (
                      <span title={copy("selfHint")}>
                        {roleLabel(user.role)} ({copy("you")})
                      </span>
                    ) : (
                      <McvvAdminRoleForm
                        userId={user.id}
                        userName={user.name}
                        currentRole={user.role}
                        roles={roles}
                        confirmTemplate={copy.raw("confirm") as string}
                        confirmTitle={copy("confirmTitle")}
                        confirmButton={copy("confirmButton")}
                        submitLabel={copy("change")}
                        selectLabel={copy("colRole")}
                        emptyLabel={copy("roleNone")}
                        back={back}
                      />
                    )}
                    {hasStartCorridorRole(user.role, grantsByUser.get(user.id)) ? (
                      <form
                        action={changeStartCorridor}
                        className="mt-2 flex flex-wrap items-center gap-2"
                        data-testid={`corridor-form-${user.id}`}
                      >
                        <input type="hidden" name="userId" value={user.id} />
                        <input type="hidden" name="back" value={back} />
                        <label className="flex items-center gap-2 text-xs text-race-muted">
                          {copy("corridor")}
                          <select
                            name="corridor"
                            defaultValue={user.startCorridor ? String(user.startCorridor) : ""}
                            className="h-9 border border-race-line bg-race-surface px-2 text-sm text-foreground"
                            title={copy("corridorHint", { first: secondStartFrom })}
                          >
                            <option value="">{copy("corridorNone")}</option>
                            <option value="1">
                              {copy("corridor1", { last: secondStartFrom - 1 })}
                            </option>
                            <option value="2">
                              {copy("corridor2", { first: secondStartFrom })}
                            </option>
                          </select>
                        </label>
                        <Button
                          type="submit"
                          variant="outline"
                          className="h-9 border-race-line bg-race-surface px-3 text-xs"
                        >
                          {copy("corridorSave")}
                        </Button>
                      </form>
                    ) : null}
                    {canWriteUsers &&
                    isDeletableUnverifiedUser(
                      user,
                      {
                        ...emptyUnverifiedRelationCounts(),
                        roleGrants: grantsByUser.get(user.id)?.length ?? 0,
                        messageThreads: threadsByUser.get(user.id) ?? 0,
                        messages: messagesByUser.get(user.id) ?? 0,
                        registrations: countByEmail.get(user.email.toLowerCase()) ?? 0,
                      },
                      { now: new Date(), requireTtl: false },
                    ) ? (
                      <form
                        action={deleteUnverifiedUserAction}
                        className="mt-2"
                        data-testid={`unverified-delete-form-${user.id}`}
                      >
                        <input type="hidden" name="userId" value={user.id} />
                        <input type="hidden" name="back" value={back} />
                        <ConfirmSubmitButton
                          destructive
                          variant="outline"
                          name="potvrzeno"
                          value="ano"
                          title={copy("deleteUnverifiedTitle")}
                          description={copy("deleteUnverifiedConfirm", { email: user.email })}
                          confirmLabel={copy("deleteUnverifiedConfirmButton")}
                          className="h-8 border-race-line bg-race-surface px-2 text-xs"
                          data-testid={`unverified-delete-${user.id}`}
                        >
                          {copy("deleteUnverified")}
                        </ConfirmSubmitButton>
                      </form>
                    ) : null}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {pages > 1 ? (
          <p className="mt-4 flex flex-wrap gap-3 text-sm">
            {Array.from({ length: pages }, (_, index) => index + 1).map((number) => (
              <Link
                key={number}
                href={{
                  pathname: "/admin/uzivatele",
                  query: { ...filterQuery, strana: String(number) },
                }}
                className={
                  number === page
                    ? "font-semibold text-race-accent"
                    : "text-race-muted hover:text-foreground"
                }
              >
                {number}
              </Link>
            ))}
          </p>
        ) : null}

        <section className="mt-12">
          <h2 className="font-display text-xl font-semibold">{copy("auditTitle")}</h2>
          {audit.length === 0 ? (
            <p className="mt-2 text-sm text-race-muted">{copy("auditEmpty")}</p>
          ) : (
            <ul className="mt-3 grid gap-1 text-sm">
              {audit.map((entry) => {
                const detail = (entry.detail ?? {}) as {
                  email?: string;
                  from?: string;
                  to?: string;
                };
                return (
                  <li key={entry.id} className="text-race-muted">
                    {new Intl.DateTimeFormat(locale === "en" ? "en-GB" : "cs-CZ", {
                      dateStyle: "short",
                      timeStyle: "short",
                      timeZone: "Europe/Prague",
                    }).format(entry.createdAt)}{" "}
                    –{" "}
                    {copy("auditLine", {
                      actor: entry.actorEmail,
                      email: detail.email ?? entry.target ?? "",
                      from: roleLabel(detail.from ?? ""),
                      to: roleLabel(detail.to ?? ""),
                    })}
                  </li>
                );
              })}
            </ul>
          )}
        </section>
      </div>
    </main>
  );
}

export const dynamic = "force-dynamic";
