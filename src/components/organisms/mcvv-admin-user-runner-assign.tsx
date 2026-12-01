import { Link2 } from "lucide-react";

import { Button } from "@/components/ui/button";
import { assignUserRunnerAction } from "@/lib/admin/runner-link-actions";
import { withRequestedRunner, type SuggestedLinkRunner } from "@/lib/admin/account-link-status";
import { Link } from "@/i18n/routing";

export type McvvAdminUserRunnerAssignCopy = {
  assignHint: string;
  assignFromEntries: string;
  assignEmpty: string;
  assignManual: string;
  assign: string;
  assignMore: string;
  yearClub: (year: number, club: string | null) => string;
  requested: string;
};

type Props = Readonly<{
  userId: number;
  requestedRunnerId: string | null;
  suggestions: readonly SuggestedLinkRunner[];
  back?: string;
  returnTo?: "users";
  copy: McvvAdminUserRunnerAssignCopy;
}>;

/**
 * Kompaktní nabídka spárování účtu s běžcem z přihlášek (jeden klik)
 * a ručním ID jako zálohou.
 */
export function McvvAdminUserRunnerAssign({
  userId,
  requestedRunnerId,
  suggestions,
  back,
  returnTo,
  copy,
}: Props) {
  const runners = withRequestedRunner(suggestions, requestedRunnerId);
  return (
    <details className="relative" data-testid={`user-link-assign-${userId}`}>
      <summary className="inline-flex cursor-pointer list-none items-center gap-1 text-xs font-semibold text-race-accent hover:underline [&::-webkit-details-marker]:hidden">
        <Link2 className="size-3.5 shrink-0" aria-hidden="true" />
        {copy.assignHint}
      </summary>
      <div className="mt-2 min-w-[16rem] max-w-xs rounded-md border border-race-line bg-race-surface p-3 shadow-sm">
        <p className="text-xs font-semibold text-race-muted">{copy.assignFromEntries}</p>
        {runners.length === 0 ? (
          <p className="mt-2 text-xs text-race-muted">{copy.assignEmpty}</p>
        ) : (
          <ul className="mt-2 grid gap-1.5">
            {runners.map((runner) => (
              <li key={runner.runnerId}>
                <form action={assignUserRunnerAction}>
                  <input type="hidden" name="userId" value={userId} />
                  <input type="hidden" name="runnerId" value={runner.runnerId} />
                  {returnTo ? <input type="hidden" name="returnTo" value={returnTo} /> : null}
                  {back ? <input type="hidden" name="back" value={back} /> : null}
                  <button
                    type="submit"
                    className="flex w-full flex-col items-start rounded-md border border-race-line/70 px-2 py-1.5 text-left text-xs hover:border-race-accent/50 hover:bg-race-accent/10"
                    data-testid={`user-link-pick-${userId}-${runner.runnerId}`}
                  >
                    <span className="font-semibold text-foreground">
                      {runner.name}
                      {requestedRunnerId === runner.runnerId ? (
                        <span className="ml-1 font-medium text-race-muted">({copy.requested})</span>
                      ) : null}
                    </span>
                    <span className="text-race-muted">
                      {runner.runnerId}
                      {runner.lastYear > 0
                        ? ` · ${copy.yearClub(runner.lastYear, runner.lastClub)}`
                        : ""}
                    </span>
                  </button>
                </form>
              </li>
            ))}
          </ul>
        )}
        <form action={assignUserRunnerAction} className="mt-3 grid gap-1.5">
          <input type="hidden" name="userId" value={userId} />
          {returnTo ? <input type="hidden" name="returnTo" value={returnTo} /> : null}
          {back ? <input type="hidden" name="back" value={back} /> : null}
          <label className="grid gap-1 text-xs">
            <span className="text-race-muted">{copy.assignManual}</span>
            <input
              name="runnerId"
              required
              maxLength={8}
              pattern="[0-9]{8}"
              className="h-8 border border-race-line bg-background px-2 font-mono"
            />
          </label>
          <Button
            type="submit"
            variant="outline"
            className="h-8 w-fit border-race-line bg-race-surface px-2 text-xs"
          >
            {copy.assign}
          </Button>
        </form>
        <p className="mt-2 text-xs">
          <Link
            href={{
              pathname: "/admin/uzivatele/propojeni",
              query: { userId: String(userId) },
            }}
            className="font-medium text-race-accent hover:underline"
          >
            {copy.assignMore}
          </Link>
        </p>
      </div>
    </details>
  );
}
