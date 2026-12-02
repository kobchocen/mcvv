import { Link } from "@/i18n/routing";
import type { AccountRunnerCard } from "@/lib/account/runner-card";
import { formatRaceTime } from "@/lib/utils";

export type AccountRunnerCardCopy = {
  born: string;
  club: string;
  noClub: string;
  pb: string;
  starts: string;
  openProfile: string;
};

function Fact({ label, value }: { label: string; value: string }) {
  return (
    <div className="min-w-0">
      <dt className="text-[11px] font-medium uppercase tracking-[0.08em] text-race-dim">{label}</dt>
      <dd className="mt-0.5 truncate text-base font-semibold tabular-nums text-foreground dark:text-white">
        {value}
      </dd>
    </div>
  );
}

/** Karta spárovaného běžce na stránce Můj účet: veřejné údaje a odkaz na veřejný profil. */
export function McvvAccountRunnerCard({
  runner,
  copy,
}: {
  runner: AccountRunnerCard;
  copy: AccountRunnerCardCopy;
}) {
  return (
    <div
      data-testid="account-runner-card"
      className="rounded-[12px] border border-race-line/60 bg-race-surface p-4 sm:p-5"
    >
      <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
        <p className="font-display text-xl font-semibold text-foreground dark:text-white">
          {runner.name}
        </p>
        <p className="text-sm text-race-muted">{copy.born}</p>
      </div>
      <dl className="mt-4 grid grid-cols-3 gap-3 border-t border-race-line/40 pt-4">
        <Fact label={copy.pb} value={runner.pb != null ? formatRaceTime(runner.pb) : "—"} />
        <Fact label={copy.starts} value={String(runner.startsCount)} />
        <Fact label={copy.club} value={runner.lastClub ?? copy.noClub} />
      </dl>
      <p className="mt-4 text-sm">
        <Link
          href={{ pathname: "/bezec/[id]", params: { id: runner.id } }}
          className="font-medium text-race-accent hover:underline"
        >
          {copy.openProfile} →
        </Link>
      </p>
    </div>
  );
}
